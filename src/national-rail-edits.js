import {createRailLineModel, setRailBends, stopPair} from './rail-line-edits.js';
import {metroRailIds} from '../data/rail-identity-links.js';

// LJ-RAIL-ONE-NET · The timetable is shared. Each saved set of changes owns only its replacement rides.
const projections = new WeakMap();
const bare = ref=>ref.replace(/^-/,'');
const stationKey = group=>'n02_station_'+group;
const lineKey = id=>metroRailIds.get(id) || id;
const pairKey = (line,a,b)=>line+':'+stopPair(a,b);

function arcPoints(arc,tracks) {
  const points = [];
  for (const ref of arc.tracks || []) {
    const path = tracks.get(bare(ref))?.xy;
    if (path) points.push(...(ref.startsWith('-') ? path.toReversed() : path));
  }
  return points;
}

// Physical intervals, not train names or stopping patterns, are the editable units.
function projectNetwork(net) {
  if (projections.has(net)) return projections.get(net);
  const {groups,platforms,arcs,tracks,graph,directory}=net;
  const stations=new Map(), lines=new Map(), edges=new Map(), references=new Map(), pairs=new Map();
  for (const rides of graph.values()) for (const {kind,row,service,reverse} of rides) {
    if (kind!=='rail' || reverse || row.arcs?.length!==1) continue;
    const id=bare(row.arcs[0]), prior=references.get(id);
    if (!prior || (service.kind==='local' && prior.service.kind!=='local'))
      references.set(id,{service,seconds:row.seconds,from:platforms.get(row.a)?.group});
  }
  for (const [group,row] of groups) {
    if (!directory.has(group) || !row.xy) continue;
    const published=net.resolvePublishedStation?.(group);
    const stationId=stationKey(group);
    stations.set(stationId,{stationId,group,networkOnly:true,
      label:published?.name || row.name,longitude:row.xy[0],latitude:row.xy[1],
      ...(published?.officialRail?.sourceGroupCodes[0]===group ? {placeId:published.id,aliases:[published.id]} : {})});
  }
  for (const arc of arcs.values()) {
    const line=net.lines.get(arc.line), reference=references.get(arc.id);
    const a=stationKey(platforms.get(arc.a)?.group), b=stationKey(platforms.get(arc.b)?.group);
    if (!line || !reference || !stations.has(a) || !stations.has(b) || a===b) continue;
    const lineId=lineKey(arc.line);
    if (!lines.has(lineId)) lines.set(lineId,{lineId,networkId:arc.line,operatorNameJa:line.operator,
      nameJa:line.name,label:[line.operator,line.name].filter(Boolean).join('・')});
    const edge={edgeId:arc.id,lineId,fromStationId:a,toStationId:b,referenceTravelSeconds:reference.seconds,
      trackDistanceKm:arc.metres/1000,geometry:()=>arcPoints(arc,tracks)};
    if (reference.service.kind==='local') {
      edge.localService=reference.service.id;
      if (reference.service.direction==='forward') edge.oneWayFrom=stationKey(reference.from);
    }
    edges.set(arc.id,edge);
    const key=pairKey(lineId,a,b);
    if (!pairs.has(key)) pairs.set(key,[]);
    pairs.get(key).push(edge);
  }
  const result={stations,lines,edges,pairs};
  projections.set(net,result);
  return result;
}

function stationGroup(row) {
  return [row.railStationId,row.mapStationId,row.stationId,...(row.aliases || [])]
    .find(id=>id?.startsWith('n02_station_'));
}

function editorModel(geo2,base,changes,places,source) {
  const stations=new Map(source.stations), lines=new Map(source.lines);
  for (const row of base.stationAnchors) {
    const id=stationGroup(row), stop=stations.get(id);
    if (stop) stations.set(id,{...stop,...row,stationId:id,networkOnly:false,
      aliases:[...(row.aliases || []),...(stop.aliases || []),row.stationId]});
  }
  for (const row of base.railNetwork.lines) {
    const line=lines.get(row.lineId);
    if (line) lines.set(row.lineId,{...line,...row});
  }
  const data={stationAnchors:[...stations.values()],railNetwork:{lines:[...lines.values()],edges:[...source.edges.values()]}};
  const unedited=new Map(places.filter(row=>row.railSource).map(row=>[row.id,row.railSource]));
  function linkedStation(stop) {
    if (stop.personal || !stop.placeId) return;
    const source=unedited.get(stop.placeId);
    const match=geo2.stopFor(source || {id:stop.placeId,kind:'station',name:stop.label},source?.coordinates || stop,true);
    if (match && stations.has(stationKey(match.id))) return stationKey(match.id);
  }
  return createRailLineModel(data,changes,places,linkedStation);
}

function changesFor(model,source) {
  const {added,removed,records}=model.changes;
  const omitted=new Set(removed), times=new Map(), shapes=new Map(), newEdges=[], names=new Map();
  for (const line of model.editedRailways) {
    if (line.name!==line.originalLabel) names.set(line.id,line.name);
  }
  for (const edge of added) {
    const key=pairKey(edge.lineId,edge.fromStationId,edge.toStationId);
    const prior=source.pairs.get(key);
    if (!prior) {newEdges.push(edge);continue;}
    for (const old of prior) {
      omitted.delete(old.edgeId);
      if (edge.manual) times.set(old.edgeId,edge.referenceTravelSeconds);
      if (edge.drawn) {
        const {points}=model.changes.pathsByEdge.get(edge.edgeId);
        shapes.set(old.edgeId,edge.fromStationId===old.fromStationId ? points : points.toReversed());
      }
    }
  }
  return {omitted,times,shapes,newEdges,names,records};
}

function prepareDrawings(net,model,source,delta) {
  const reshaped=new Set(delta.newEdges.map(edge=>edge.lineId));
  for (const id of delta.omitted) reshaped.add(source.edges.get(id)?.lineId);
  for (const id of delta.shapes.keys()) reshaped.add(source.edges.get(id).lineId);
  for (const line of model.editedRailways) {
    if (!line.networkId) continue;
    if (!reshaped.has(line.id)) {
      line.paths=[];
      line.keepBase=true;
      continue;
    }
    // Overview strokes are simplified. Only replace them if their own source is present in full.
    const points=new Set();
    for (const ref of net.lines.get(line.networkId)?.tracks || []) {
      for (const point of net.tracks.get(bare(ref))?.xy || []) points.add(point.join(','));
    }
    line.sourcePoints=points;
    // The capital drawing occasionally combines a main line and its branch in one stroke.
    line.parallelPaths=name=>{
      const other=[...source.lines.values()].find(row=>row.operatorNameJa===line.operator && row.nameJa===name);
      if (!other) return [];
      return [...source.edges.values()].filter(e=>e.lineId===other.lineId)
        .map(edge=>({points:edge.geometry(),schematic:false})).filter(p=>p.points.length>1);
    };
  }
}

function personalNetwork(geo2,model,delta) {
  const {graph,arcs,platforms,directory}=geo2.network;
  const {omitted,times,newEdges,names}=delta;
  const outgoing=new Map(), nodes=new Map(), endpoints=new Map(), stationLabels=new Map();
  const lineInfo=new Map(model.lines.map(line=>[line.lineId,line]));
  function changeRide(edge) {
    const refs=edge.row.arcs;
    if (edge.kind!=='rail' || !refs?.length) return edge;
    // A through or express train cannot bridge an interval the author removed or retimed.
    if (refs.some(ref=>omitted.has(bare(ref)) || (refs.length>1 && times.has(bare(ref))))) return null;
    const first=bare(refs[0]), seconds=times.get(first), line=arcs.get(first)?.line;
    const name=names.get(lineKey(line));
    if (seconds===undefined && !name) return edge;
    const changed={...edge};
    if (seconds!==undefined) changed.row={...edge.row,seconds};
    if (name && refs.every(ref=>arcs.get(bare(ref))?.line===line))
      changed.service={...edge.service,personalName:name};
    return changed;
  }
  if (omitted.size || times.size || [...names.keys()].some(id=>model.builtinIds.has(id))) {
    for (const [node,rides] of graph) {
      const next=rides.map(changeRide);
      if (next.some((edge,i)=>edge!==rides[i])) outgoing.set(node,next.filter(Boolean));
    }
  }
  function endpoint(id) {
    if (endpoints.has(id)) return endpoints.get(id);
    const station=model.transferStop(id);
    if (!station) return null;
    const key=station.stationId;
    let stop=endpoints.get(key) || directory.get(station.group);
    if (!stop && station.linkedStationId) stop=geo2.stopFor({id:station.linkedStationId,kind:'station'});
    if (!stop) {
      const node='personal-stop:'+key;
      stop={id:key,placeId:station.placeId,name:station.label,xy:[station.longitude,station.latitude],nodes:[node]};
      nodes.set(node,stop);
    } else if (!station.personal && station.placeId) stationLabels.set(stop.id,station.label);
    endpoints.set(id,stop);
    endpoints.set(key,stop);
    if (station.placeId) endpoints.set(station.placeId,stop);
    return stop;
  }
  for (const row of model.stations.values()) if (row.linkedStationId) endpoint(row.stationId);
  function add(a,b,row,service,reverse) {
    if (!outgoing.has(a)) outgoing.set(a,[...(graph.get(a) || [])]);
    outgoing.get(a).push({kind:'rail',a,b,row,service,reverse});
  }
  // Board at a real platform of this line when one exists. Changing platforms requires
  // a real ride or a published transfer. Never insert implicit links between official tracks.
  function boarding(stop,lineId) {
    if (!lineId) return stop.nodes;
    const own=stop.nodes.filter(id=>platforms.get(id)?.line===lineId);
    return own.length ? own : stop.nodes;
  }
  for (const edge of newEdges) {
    const from=endpoint(edge.fromStationId), to=endpoint(edge.toStationId);
    if (!from || !to || from===to) continue;
    const line=lineInfo.get(edge.lineId);
    const service={id:edge.localService || (line.networkId ? 'local:'+line.networkId : line.lineId),kind:'local',
      name:line.nameJa,personalName:names.get(line.lineId),selfBuilt:!line.networkId};
    const row={id:edge.edgeId,seconds:edge.referenceTravelSeconds,rough:model.roughEdges.has(edge.edgeId),
      personalPath:model.changes.pathsByEdge.get(edge.edgeId)};
    for (const a of boarding(from,line.networkId)) for (const b of boarding(to,line.networkId)) {
      add(a,b,row,service,false);
      if (!edge.oneWayFrom) add(b,a,row,service,true);
    }
  }
  return {nodes,outgoing,endpoints,stationLabels,shapes:delta.shapes};
}

// The capital estimator still supplies local access, ground modes and a few station transfers.
// Do not let its other copy of a modified interval restore the superseded route.
function capitalModel(base,model,source,delta,places) {
  const {omitted,times,names,records,newEdges,shapes}=delta;
  const drawn=new Map();
  const legacyIds=new Map(base.stationAnchors.map(s=>[stationGroup(s),s.stationId]));
  const stationIds=new Map(base.stationAnchors.map(s=>[s.stationId,stationGroup(s)]));
  const changed=new Map();
  for (const id of [...omitted,...times.keys()]) {
    const edge=source.edges.get(id);
    if (!edge) continue;
    if (!changed.has(edge.lineId)) changed.set(edge.lineId,new Set());
    changed.get(edge.lineId).add(edge.fromStationId).add(edge.toStationId);
  }
  function currentEdge(edge) {
    const ends=changed.get(edge.lineId);
    if (!ends && !shapes.size) return edge;
    const a=stationIds.get(edge.fromStationId), b=stationIds.get(edge.toStationId);
    const match=source.pairs.get(pairKey(edge.lineId,a,b));
    if (!match) return ends?.has(a) || ends?.has(b) ? null : edge;
    if (match.some(row=>omitted.has(row.edgeId))) return null;
    const points=shapes.get(match[0].edgeId);
    if (points) drawn.set(edge.edgeId,{points,schematic:false,
      from:match[0].fromStationId===a ? edge.fromStationId : edge.toStationId});
    const seconds=times.get(match[0].edgeId);
    return seconds===undefined ? edge : {...edge,referenceTravelSeconds:seconds};
  }
  const network=base.railNetwork;
  const lines=network.lines.map(line=>names.has(line.lineId) ? {...line,label:names.get(line.lineId)} : line);
  const own={};
  const convert=id=>{
    const target=model.transferStop(id)?.stationId || id;
    return legacyIds.get(target) || target;
  };
  for (const record of Object.values(records)) {
    if (model.builtinIds.has(record.id)) continue;
    const stations=Object.values(record.stations || {}).map(stop=>{
      const id=convert(stop.stationId);
      return [id,{...stop,stationId:id}];
    });
    const sections=record.sections.map(({bends,...s})=>{
      const section={...s,stops:s.stops.map(convert),minutes:Object.fromEntries(
        Object.entries(s.minutes || {}).map(([pair,value])=>[stopPair(...JSON.parse(pair).map(convert)),value]))};
      for (const [pair,points] of Object.entries(bends || {})) {
        const [a,b]=JSON.parse(pair).map(convert);
        setRailBends(section,a,b,points);
      }
      return section;
    });
    own[record.id]={...record,stations:Object.fromEntries(stations),sections};
  }
  // Some station interchanges exist only in this data. An insertion must reach those too.
  for (const edge of newEdges) {
    if (!model.builtinIds.has(edge.lineId) || !network.lines.some(line=>line.lineId===edge.lineId)) continue;
    const row=own[edge.lineId] ||= {id:edge.lineId,name:records[edge.lineId].name,stations:{},sections:[]};
    const stops=[edge.fromStationId,edge.toStationId].map(id=>{
      const stationId=convert(id);
      row.stations[stationId]={...model.stations.get(id),stationId};
      return stationId;
    });
    const minutes=edge.manual ? {[stopPair(...stops)]:edge.referenceTravelSeconds/60} : {};
    const section={id:edge.edgeId,stops,removedEdges:[],closed:false,minutes};
    if (edge.drawn) setRailBends(section,stops[0],stops[1],model.changes.pathsByEdge.get(edge.edgeId).points.slice(1,-1));
    row.sections.push(section);
  }
  const edges=network.edges.map(currentEdge).filter(Boolean);
  const capital=createRailLineModel({...base,railNetwork:{...network,lines,edges}},own,places);
  for (const [id,path] of drawn) capital.changes.pathsByEdge.set(id,path);
  return capital;
}

export function railViews(geo2,base,edits,places,hasCapital) {
  if (!geo2?.network) {
    const model=createRailLineModel(base,edits,places);
    const names=new Map(model.editedRailways.filter(l=>l.name!==l.originalLabel).map(l=>[l.id,l.name]));
    return {model,capital:model,names};
  }
  const source=projectNetwork(geo2.network);
  const model=editorModel(geo2,base,edits,places,source);
  const delta=changesFor(model,source);
  prepareDrawings(geo2.network,model,source,delta);
  const personal=model.editedRailways.length || places.some(p=>p.mapStationId) ? personalNetwork(geo2,model,delta) : null;
  const capital=hasCapital ? capitalModel(base,model,source,delta,places) : createRailLineModel(base);
  return {model,capital,personal,names:delta.names};
}
