import { computeCastTravelOptions, injectActionIntoTextarea } from './cast-drama-actions.js';
import { buildTrafficComment, isSameStationWalk } from './traffic-comment.js';

const locationOnly = { id: 'location_only', label: '仅地点' };

export function createCastRoutePlan(chat) {
  return {chat, routeOrigin:null, routeDestination:null, originActor:null, destinationActor:null, mode:'', revision:0};
}

const placeField = {origin:'routeOrigin', destination:'routeDestination'};
const otherSide = {origin:'destination', destination:'origin'};

function writeActor(plan, side, row, mapId) {
  const previous = plan[side+'Actor'], oldPlace = plan[placeField[side]];
  const place = row?.entity || null;
  const boardId = row?.boardId || place?.boardId || mapId;
  const displayName = row?.nickname || row?.name;
  if (previous?.id === row?.id && previous?.name === row?.name && previous?.displayName === displayName &&
      (!row || previous?.boardId === boardId) && oldPlace === place) return;
  if (oldPlace?.id !== place?.id || (row && previous?.boardId !== boardId)) plan.mode='';
  plan[side+'Actor'] = row ? {id:row.id,name:row.name,displayName,boardId} : null;
  plan[placeField[side]] = place;
  ++plan.revision;
}

export function selectCastRouteActor(plan, side, row, mapId) {
  if (!placeField[side] || !row?.id || !row.name || !row.entity?.id || row.canDestination === false) return;
  if (plan[side+'Actor']?.id === row.id) return writeActor(plan,side,null,mapId);
  const opposite=otherSide[side];
  if (plan[opposite+'Actor']?.id === row.id) writeActor(plan,opposite,null,mapId);
  writeActor(plan,side,row,mapId);
}

export function reconcileCastRouteActors(plan, rows, mapId) {
  for (const side of ['origin','destination']) {
    const actor = plan[side+'Actor'];
    if (!actor) continue;
    const row = rows.find(item=>item.id === actor.id);
    writeActor(plan,side,row?.entity && row.canDestination !== false ? row : null,mapId);
  }
}

// LJ-R62D-CAST-DEPARTURE: actor identities belong to the visible sentence, geography to the comment.
export function getCastDepartureView({ origin = null, destination = null, originActor = null, destinationActor = null,
  mode = '', estimates = {}, pending = false, independentBoard = false } = {}) {
  const complete = Boolean(origin && destination && originActor && destinationActor && originActor.id !== destinationActor.id);
  const fromBoard = originActor?.boardId || origin?.boardId, toBoard = destinationActor?.boardId || destination?.boardId;
  const acrossBoards = Boolean(fromBoard && toBoard && fromBoard !== toBoard);
  const samePlace = Boolean(complete && origin.id && origin.id === destination.id && !acrossBoards);
  const onlyPlace = samePlace || independentBoard || acrossBoards;
  const waiting = Boolean(complete && pending && !onlyPlace);
  let modes = [], selected = '';
  if (complete && !waiting) {
    if (!onlyPlace) {
      const travel = computeCastTravelOptions({ originPlace:origin, destinationPlace:destination, transitResult:{estimates} });
      const walk = travel.modes.find(item=>item.id === 'walking');
      modes = walk && walk.minutes <= 15 ? [walk] : travel.modes.filter(item=>item.id === 'public_transit' || item.id === 'driving');
    }
    if (!modes.length) modes=[locationOnly];
    selected = modes.some(item => item.id === mode) ? mode : modes[0].id;
  }
  return { origin, destination, originActor, destinationActor, modes, mode: selected, estimates, pending: waiting,
    ready: complete && !waiting, samePlace };
}

export function departMapCastRoute({ view, endpoints, textarea }) {
  if (!view?.ready) return { ok: false, error: '请先选好起终点并等待算路' };
  const start = endpoints?.origin, endpoint = endpoints?.destination;
  if (!start?.label || !endpoint?.label) return { ok: false, error: '起终点缺少可用的地名' };
  const spokenText = view.originActor.name + '前往' + view.destinationActor.name + '处';
  let geoComment = '';
  if (view.mode !== 'location_only' && !view.samePlace) {
    const estimate = view.mode === 'walking' && !view.estimates.walking?.ok &&
      isSameStationWalk('public_transit',view.estimates.public_transit) ? view.estimates.public_transit : view.estimates[view.mode];
    geoComment = buildTrafficComment({ origin:start, destination:endpoint, mode:view.mode, estimate });
  }
  if (!geoComment) {
    const placeName = label => label.replace(/[\r\n]+/g,' ').replace(/--/g,'—').trim();
    geoComment = '<!--traffic info： 从 '+placeName(start.label)+'处出发，至 '+placeName(endpoint.label)+'（目的地） -->';
  }
  const result = injectActionIntoTextarea(textarea,spokenText,geoComment,{ preserveExisting: true });
  return { ...result, spokenText, geoComment };
}
