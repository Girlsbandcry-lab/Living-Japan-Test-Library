import { computeCastTravelOptions, injectActionIntoTextarea } from './cast-drama-actions.js';
import { buildLocationComment, buildTrafficComment, isSameStationWalk } from './traffic-comment.js';

const locationOnly = { id: 'location_only', label: '仅地点' };

// LJ-R62D-CAST-DEPARTURE: actor identities belong to the visible sentence, geography to the comment.
export function getCastDepartureView({ origin = null, destination = null, originActor = null, destinationActor = null,
  mode = '', estimates = {}, pending = false, independentBoard = false } = {}) {
  const complete = Boolean(origin && destination);
  const fromBoard = originActor?.boardId || origin?.boardId, toBoard = destinationActor?.boardId || destination?.boardId;
  const acrossBoards = Boolean(fromBoard && toBoard && fromBoard !== toBoard);
  const samePlace = Boolean(complete && origin.id && origin.id === destination.id && !acrossBoards);
  const onlyPlace = samePlace || independentBoard || acrossBoards;
  const waiting = Boolean(complete && pending && !onlyPlace);
  let modes = [], selected = '';
  if (complete) {
    const travel = computeCastTravelOptions({ originPlace: origin, destinationPlace: destination, transitResult: { estimates } });
    modes = onlyPlace ? [locationOnly] : travel.modes;
    selected = modes.some(item => item.id === mode) ? mode : (modes.find(item => item.id === travel.defaultMode) || modes[0]).id;
  }
  return { origin, destination, originActor, destinationActor, modes, mode: selected, estimates, pending: waiting,
    ready: complete && (!waiting || mode === 'location_only'), samePlace };
}

export function departMapCastRoute({ view, endpoints, textarea, prependUserMacro = false }) {
  if (!view?.ready) return { ok: false, error: '请先选好起终点并等待算路' };
  const endpoint = endpoints?.destination;
  if (!endpoint?.label) return { ok: false, error: '终点缺少可用的地名' };
  const short = String(view.destination.shortName || view.destination.name || view.destination.label || endpoint.label);
  const from = view.originActor?.name || '', to = view.destinationActor?.name || '';
  const lead = from || (prependUserMacro ? '{{user}}' : '');
  let spokenText = lead + '前往' + (to ? to + '处' : short);
  if (view.samePlace && from && to) {
    const sameActor = view.originActor.id && view.originActor.id === view.destinationActor.id;
    spokenText = from + '在' + short + (sameActor ? '' : '与' + to + '汇合');
  }
  let geoComment = '';
  if (view.mode !== 'location_only' && !view.samePlace && endpoints.origin?.label) {
    const estimate = view.mode === 'walking' && !view.estimates.walking?.ok &&
      isSameStationWalk('public_transit',view.estimates.public_transit) ? view.estimates.public_transit : view.estimates[view.mode];
    geoComment = buildTrafficComment({ origin: endpoints.origin, destination: endpoint, mode: view.mode, estimate });
  }
  if (!geoComment) geoComment = buildLocationComment(endpoint.label);
  const result = injectActionIntoTextarea(textarea,spokenText,geoComment,{ preserveExisting: true });
  return { ...result, spokenText, geoComment };
}
