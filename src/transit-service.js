import transit from './legacy/transit-time.js';
import { buildTrafficComment } from './traffic-comment.js';
import { canonicalPlaceContext } from './place-identities.js';
import { navigationCoordinates } from './living-area-map.js';
import { railViews } from './national-rail-edits.js';
import { createGeo2Transit, loadGeo2Transit } from './geo2-transit.js';
import { isRailStation } from './station-presentation.js';
export { geo2TransitVersion } from './geo2-transit.js';

// LJ-METRO-TRANSIT-20261031: current place identities and access legs share the preserved reference estimator.
const REGIONS = { '11': 'saitama', '12': 'chiba', '13': 'tokyo', '14': 'kanagawa' };
// LJ-ROUTE-ADMIN-ENDPOINT: the map and the estimator use the same geographic identity.
export const isAdministrativeEndpoint = entity => !entity || entity.isAdministrative || entity.browseOnly || entity.type === '行政区'
  || ['country', 'prefecture', 'city', 'ward', 'special_ward', 'town', 'village', 'administrative', 'region'].includes(entity.kind)
  || entity.id?.startsWith('admin:') || entity.source?.namespace === 'administration';
const coordinate = value => Array.isArray(value) ? { longitude: value[0], latitude: value[1] } : value;
const validCoordinate = value => value && Number.isFinite(value.longitude) && Number.isFinite(value.latitude);
export function physicalRouteCoordinates(entity) {
  const point = coordinate(navigationCoordinates(entity));
  return validCoordinate(point) ? point : null;
}
const identifiers = entity => [...new Set([entity.id, entity.legacyPlaceId, ...(entity.sourceIds || []), ...(entity.allSourceIds || [])].filter(Boolean))];
// LJ-054: preserve base rows and the first unique supplement row; expose repeated identifiers.
function mergeSupplement(original, additions, key, duplicates) {
  const known = new Set(original.map(item => item[key]));
  const seen = new Set();
  const merged = [...original];
  for (const item of additions) {
    const id = item[key];
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
    if (known.has(id)) continue;
    known.add(id);
    merged.push(item);
  }
  return merged;
}

export function railInputsFor(saved={}) {
  const lineEdits=saved?.railLineEdits || {};
  const places={...saved?.placeEdits?.created,...saved?.placeEdits?.overrides};
  const stationFields=Object.entries(places)
    .filter(([,row])=>row.coordinates || row.name || Object.hasOwn(row,'mapStationId') || isRailStation(row))
    .map(([id,row])=>[id,row.name,row.coordinates,row.mapStationId,row.typeId,row.type]);
  return {lineEdits,stationFields,key:JSON.stringify([lineEdits,stationFields])};
}

export async function effectiveRailPlaces({lineEdits,stationFields},catalog) {
  if (!catalog) return [];
  const ids=new Set(stationFields.map(([id])=>id));
  for (const line of Object.values(lineEdits)) for (const station of Object.values(line.stations || {})) {
    if (station.placeId) ids.add(station.placeId);
  }
  const lookup=async id=>await catalog.resolve?.(id) || catalog.get?.(id);
  const places=[];
  let batch=[...ids];
  while (batch.length) {
    const rows=(await Promise.all(batch.map(lookup))).filter(isRailStation);
    batch=[];
    for (const row of rows) {
      places.push(row);
      if (row.mapStationId && !ids.has(row.mapStationId)) {
        ids.add(row.mapStationId);
        batch.push(row.mapStationId);
      }
    }
  }
  return Promise.all(places.map(async row=>{
    if (!row.personalEdited || row.userCreated || row.personalPlace || row.officialRail?.sourceGroupCodes?.length) return row;
    const base=await catalog.resolveBuiltin?.(row.id);
    if (!isRailStation(base)) return row;
    const railSource={id:base.id,name:base.name,kind:'station',coordinates:physicalRouteCoordinates(base)};
    return {...row,railSource};
  }));
}

export function createTransitService({ fields, baseData = {}, supplement = {}, railLineEdits = {}, effectivePlaces = [], geo2 = null }) {
  const original = fields?.transitTime || {railNetwork:{}};
  const duplicates = { stationIds: new Set(), lineIds: new Set(), edgeIds: new Set() };
  const originalData = {
    ...original,
    stationAnchors: mergeSupplement(original.stationAnchors || [], supplement.stations || [], 'stationId', duplicates.stationIds),
    railNetwork: {
      ...original.railNetwork,
      lines: mergeSupplement(original.railNetwork.lines || [], supplement.lines || [], 'lineId', duplicates.lineIds),
      edges: mergeSupplement(original.railNetwork.edges || [], supplement.edges || [], 'edgeId', duplicates.edgeIds),
      transferLinks: original.railNetwork.transferLinks || [],
    },
  };
  const coverage = { regionCodes: Object.keys(REGIONS), ...(supplement.coverage || {}),
    duplicateSupplementIds: Object.fromEntries(Object.entries(duplicates).map(([key, ids]) => [key, [...ids]])) };
  if (!geo2 && !fields?.transitTime && Object.keys(railLineEdits).length) geo2=createGeo2Transit([]);
  const {model:railModel,capital,personal,names}=railViews(geo2,originalData,railLineEdits,effectivePlaces,Boolean(fields?.transitTime));
  const data=capital.data;
  const estimator = transit.createEstimator(data);
  const effectiveStations=new Map(effectivePlaces.map(station=>[station.id,station]));
  const stations = new Map(), byAlias = new Map();
  for (const station of data.stationAnchors) {
    stations.set(station.stationId, station);
    for (const id of [station.stationId, station.railStationId, station.mapStationId, ...(station.aliases || [])].filter(Boolean)) byAlias.set(id, station.stationId);
  }
  const usable = new Set([...data.railNetwork.edges, ...data.railNetwork.transferLinks].flatMap(edge => [edge.fromStationId, edge.toStationId]));
  const placeById = new Map((baseData.places || []).map(place => [place.placeId, place]));
  const crosswalk = new Map((baseData.stationAdministration?.contentStationCrosswalk || []).map(row => [row.placeId, row.railStationId]));
  const maxKm = original.model?.rail?.maximumNearestStationKm || 8;

  function resolvePhysicalEndpoint(entity) {
    if (isAdministrativeEndpoint(entity)) return null;
    if (entity.transitResolved) return entity;
    const ids = identifiers(entity), place = ids.map(id => placeById.get(id)).find(Boolean);
    const regionId = REGIONS[String(entity.regionCode)] || place?.regionId || entity.regionId || '';
    const ownPoint = physicalRouteCoordinates(entity) || physicalRouteCoordinates(place);
    const point = ownPoint || physicalRouteCoordinates(entity.routeAnchor);
    const candidates = [];
    const add = id => { const canonical = byAlias.get(id); if (canonical && !candidates.includes(canonical)) candidates.push(canonical); };
    const explicitMapStation=Object.hasOwn(entity,'mapStationId');
    for (const code of entity.officialRail?.sourceGroupCodes || []) add(`n02_station_${code}`);
    if(explicitMapStation){add(entity.mapStationId);if(!candidates.length)add(entity.id);}
    for (const id of explicitMapStation ? [] : ids) {
      add(crosswalk.get(id));
      if (id.startsWith('place:rail_station:')) add(id.slice('place:rail_station:'.length));
      if (id.startsWith('rail:mlit-station-')) add(`n02_station_${id.slice('rail:mlit-station-'.length)}`);
      if (byAlias.has(id) && (entity.type === 'station' || entity.type === '车站' || entity.type === '铁路车站' || entity.kind === 'station')) add(id);
    }
    if(!explicitMapStation)for (const id of [place?.railStationId, place?.mapStationId, place?.stationId]) add(id);
    const isStation = Boolean(entity.officialRail || entity.type === '铁路车站' || entity.type === '车站' || entity.type === 'station' || place?.kind === 'station' || entity.kind === 'station');
    if (isStation && candidates.length) {
      const station = stations.get(candidates[0]);
      return { transitResolved: true, type: 'station', id: station.stationId, sourceId: entity.id, label: entity.name || entity.label || station.label, stationIds: candidates,
        regionId: station.regionId || regionId, coordinates: validCoordinate(point) ? point : { longitude: station.longitude, latitude: station.latitude } };
    }
    if (!validCoordinate(point)) return null;
    const inScope = Object.values(REGIONS).includes(regionId);
    const accessDistance = station => ({ id:station.stationId, km:transit.haversineKm(point, station) });
    let nearby = [];
    if (entity.railAccessStation) {
      const assigned = resolvePhysicalEndpoint(entity.railAccessStation);
      nearby = (assigned?.stationIds || []).map(id => accessDistance(stations.get(id)));
    } else if (inScope && !isStation) {
      nearby = data.stationAnchors.filter(station => usable.has(station.stationId)).map(accessDistance)
        .filter(item => item.km <= maxKm).sort((a, b) => a.km - b.km || a.id.localeCompare(b.id)).slice(0, 3);
    }
    return { transitResolved: true, type: place?.sourceObjectId ? 'object' : place?.kind === 'editorial_area' ? 'area' : 'place',
      id: place?.sourceObjectId || entity.id, sourceId: entity.id, label: entity.name || entity.label || place?.label || entity.id,
      regionId, coordinates: point, stationIds: nearby.map(item => item.id),
      accessReference: nearby.length ? { basis:'straight_distance_times_1_25_at_4_kmh', candidates:nearby,
        ...(entity.railAccessStation ? {stationPlaceId:entity.railAccessStation.id} : {maximumKm:maxKm}) } : null };
  }

  // LJ-DISTRICT-TRANSIT-20261031: explicit real anchors supply routes while selected districts keep their identity and full name.
  function resolveEndpoint(entity) {
    if (isAdministrativeEndpoint(entity)) return null;
    if (entity.transitResolved) return entity;
    const ids = identifiers(entity), district = (baseData.mapRegions || []).find(row => ids.includes(row.id));
    const anchor = district?.displayAnchorPlaceId ? canonicalPlaceContext(district.displayAnchorPlaceId, baseData) :
      effectiveStations.get(entity.id) || entity;
    const legacy = resolvePhysicalEndpoint(anchor);
    if (!anchor) return null;
    const target=anchor.railAccessStation || anchor;
    const lookup=target.railSource || target;
    const nearby=geo2?.stopFor(lookup,physicalRouteCoordinates(lookup));
    const exact=personal?.endpoints.get(target.id);
    // A nearby terminal remains an option at the start or end of the journey, never a free transfer.
    const stop = exact && nearby && exact!==nearby && !target.userCreated && !target.personalPlace && personal.nodes.has(exact.nodes[0])
      ? {...exact,nodes:[...exact.nodes,...nearby.nodes]} : exact || nearby;
    if (!legacy && !stop) return null;
    const endpoint = legacy || {transitResolved:true,type:'station',id:stop.id,sourceId:entity.id,label:entity.name || stop.name,
      coordinates:{longitude:stop.xy[0],latitude:stop.xy[1]},stationIds:[]};
    if (stop) {
      endpoint.geo2Stop = stop;
      if (stop.routeLabel && !anchor.personalEdited && !anchor.userCreated && (isRailStation(anchor) || anchor.mapRole === 'station' || anchor.officialRail)) endpoint.routeLabel = stop.routeLabel;
      const point = physicalRouteCoordinates(anchor);
      if (anchor.id !== stop.id && !isRailStation(anchor) && !anchor.officialRail &&
        !['station','airport','铁路车站','机场'].includes(anchor.type) && anchor.kind !== 'airport' && anchor.mapRole !== 'station') {
        endpoint.geo2Place = {...point,label:endpoint.label};
      }
    }
    return district?.displayAnchorPlaceId ? { ...endpoint,sourceId:entity.id,label:entity.name || entity.label || district.name } : endpoint;
  }

  function estimateAll({ origin: originEntity, destination: destinationEntity }) {
    const origin = resolveEndpoint(originEntity), destination = resolveEndpoint(destinationEntity);
    const inMetro = endpoint => endpoint && Object.values(REGIONS).includes(endpoint.regionId);
    const nationalEstimate = () => geo2?.route(origin?.geo2Stop,destination?.geo2Stop,
      {origin:origin?.geo2Place,destination:destination?.geo2Place},personal);
    // The national rail package contains no routable surface network. A pair of coordinates does not establish a road.
    if (!fields?.transitTime || (geo2 && (!inMetro(origin) || !inMetro(destination)))) {
      const unavailable = mode => ({ok:false,mode,reason:'已安装资料没有连接这两个端点的路线'});
      const rail = nationalEstimate();
      return {origin,destination,coverage,estimates:{public_transit:rail || unavailable('public_transit'),
        driving:unavailable('driving'),walking:unavailable('walking'),bicycle:unavailable('bicycle')}};
    }
    const result = estimator.estimateAll({ origin, destination });
    // A displayed station may retain several official station groups; compare their existing routes without treating nearby unrelated stations as members.
    const options = endpoint => endpoint?.type === 'station' ? endpoint.stationIds.map(id => ({ ...endpoint, id, stationIds: [id] })) : [endpoint];
    for (const start of options(origin)) for (const end of options(destination)) {
      if (start === origin && end === destination) continue;
      const value = estimator.estimateRoute({ origin: start, destination: end, mode: 'public_transit' });
      const prior = result.estimates.public_transit;
      const compare = value.ok && prior.ok ? value.referenceSeconds - prior.referenceSeconds ||
        value.railPath.edgeCount - prior.railPath.edgeCount || value.railPath.transferCount - prior.railPath.transferCount : 0;
      if (value.ok && (!prior.ok || compare < 0)) result.estimates.public_transit = value;
    }
    const rail = result.estimates.public_transit;
    if (geo2) {
      const national = nationalEstimate();
      if (national && (!rail.ok || national.referenceSeconds < rail.referenceSeconds)) {
        result.estimates.public_transit = national;
        return {origin,destination,estimates:result.estimates,coverage};
      }
    }
    if (rail.ok) for (const segment of rail.railPath?.lineSegments || []) {
      if (names.has(segment.lineId)) segment.personalName=true;
    }
    const personalPaths=rail.ok && capital.routePaths(rail.railPath);
    if (personalPaths) {
      rail.railPath.displayPaths = personalPaths;
      rail.railPath.geometryPaths = personalPaths.map(path=>path.points);
      const traversals = rail.railPath.routeSteps.filter(step => step.kind !== 'access');
      for (const path of personalPaths) traversals[path.routeIndex].paths = [path];
    }
    if(rail.ok && rail.railPath?.lineSegments?.some(segment=>segment.edgeIds.some(id=>capital.roughEdges.has(id))))rail.roughRailTime=true;
    if (rail.ok && (origin?.accessReference || destination?.accessReference)) rail.accessReference = {
      basis: 'straight_distance_times_1_25_at_4_kmh', origin: origin?.accessReference || null, destination: destination?.accessReference || null,
      description: '接驳为直线距离加绕行系数的步行参考，不是已核步行路线',
    };
    return { origin, destination, estimates: result.estimates, coverage };
  }
  return { resolveEndpoint, estimateAll, railModel, format: buildTrafficComment, coverage };
}

export async function loadTransitService({ baseline, baseData, baseUrl = new URL('../', import.meta.url), fetcher = globalThis.fetch.bind(globalThis),railLineEdits,effectivePlaces }) {
  const packages = fetcher.regionIndex;
  const hasMetro = !packages?.packageMode || (fetcher.chunkFor ? Boolean(fetcher.chunkFor('src/legacy/transit-data.json')) :
    baseline?.transitTime?.load && packages.activeRegionCodes?.some(code=>Object.hasOwn(REGIONS,code)));
  const hasSupplement = hasMetro && (!packages?.packageMode || !fetcher.chunkFor || fetcher.chunkFor('data/metro-transit.json'));
  const [geo2,legacy,supplement] = await Promise.all([
    loadGeo2Transit(fetcher),hasMetro ? baseline.transitTime.load() : null,
    hasSupplement ? fetcher(new URL('data/metro-transit.json',baseUrl)).then(response=>{
      if (!response.ok) throw new Error(`首都圈铁路连接资料读取失败 (${response.status})`);
      return response.json();
    }) : {},
  ]);
  return createTransitService({fields:legacy?.data,baseData,supplement,railLineEdits,effectivePlaces,geo2});
}
