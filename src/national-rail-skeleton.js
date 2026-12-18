import data from '../data/national-rail-skeleton.js';

// LJ-R61C-RAIL-SKELETON: permanent overview geometry and official place IDs work without regional downloads.
const stations = data.stations.map(row => ({
  id: row.id, name: row.name, label: row.name, kind:'station', mapRole:'station', type:'车站',
  stationId:'n02_station_'+row.group, railStationId:'n02_station_'+row.group, sourceGroupCode:row.group,
  coordinates:row.xy, regionCode:row.pref, prefCode:row.pref, rank:row.rank, importance:row.rank,
  aliases:[row.railAlias, row.railAlias+'駅'], routeLabel:[...row.admin,row.name].join(' '),
  gateway:row.gateway, officialRail:{sourceGroupCodes:[row.group,...(row.otherGroups || [])]},
}));
const stationsById = new Map();
for (const station of stations) {
  stationsById.set(station.id,station);
  for (const code of station.officialRail.sourceGroupCodes) {
    for (const id of [code,'n02_station_'+code,'place:rail_station:n02_station_'+code,'rail:mlit-station-'+code]) {
      stationsById.set(id,station);
    }
  }
}

let previousEdits, retained;
function corridorsFor(personalRailways = []) {
  if (!personalRailways.length) return data.corridors;
  if (previousEdits === personalRailways) return retained;
  const replaced = new Map(), covered = new Map();
  for (const line of personalRailways) {
    // An edit may cover only the capital part of a national line. Native line identity alone is insufficient.
    if (!line.operator || !line.originalName || line.keepBase) continue;
    if (line.networkId && line.sourcePoints?.size) covered.set(line.networkId,line.sourcePoints);
    const key = JSON.stringify([line.operator,line.originalName]);
    if (!replaced.has(key)) replaced.set(key, new Set());
    for (const path of line.paths || []) {
      if (path.schematic || !path.points?.length) continue;
      replaced.get(key).add(JSON.stringify(path.points));
      replaced.get(key).add(JSON.stringify([...path.points].reverse()));
    }
  }
  previousEdits = personalRailways;
  retained = data.corridors.flatMap(line => {
    const identical = replaced.get(JSON.stringify([line.operator,line.sourceLine]));
    if (!identical) return [line];
    const points=covered.get(line.id.split('-').at(-1));
    const paths = line.paths.filter(path => !identical.has(JSON.stringify(path)) &&
      !(points && path.every(p=>points.has(p.join(',')))));
    if (!paths.length) return [];
    return [paths.length === line.paths.length ? line : {...line,paths}];
  });
  return retained;
}
const network = {version:data.version,source:data.source,stations,corridors:data.corridors,corridorsFor,stationById:resolveNationalRailStation};
export function getNationalRailSkeleton() {
  return network;
}

export function resolveNationalRailStation(id) {
  return stationsById.get(String(id || '')) || null;
}
