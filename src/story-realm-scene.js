import { structuredSceneFields, placeScanText } from './structured-scene-fields.js';
import { completePlaceNames } from './place-surface-names.js';
import { hasCalendarCycle, hasWorldCalendar, resolveWorldCalendar } from './world-calendar.js';
import { dateCandidates, structuredDateCandidates } from './story-calendar-tokens.js';

export const olderRealmCards = Symbol('olderRealmCards');

function timeText(entry) {
  const fields = structuredSceneFields(entry.text).filter(field => field.kind === 'time');
  return fields.length ? fields.map(field => field.value).join('\n') : entry.text;
}

export function realmDateCandidates(text, realm, includeRelative = false, structured = false) {
  return realm?.calendarSpec && realm.calendarSpec.cycleMode!=='gregorian' ? structuredDateCandidates(text, realm.calendarSpec, includeRelative)
    : dateCandidates(text, includeRelative, structured);
}

// LJ-QUEUE-3.1-REALM: assign each scene to its own location before interpreting a single date.
const scenePlaceReaders = new WeakMap();
export function scenePlaceReader(data) {
  if (scenePlaceReaders.has(data)) return scenePlaceReaders.get(data);
  let rows, regions, admins, places, names;
  function placeIn(entry) {
    const fields = structuredSceneFields(entry.text);
    const field = fields.findLast(f => (f.kind === 'location' || f.kind === 'destination') && f.value);
    const raw = field?.value || (entry.source === 'current_user' || !fields.length ? placeScanText(entry.text) : '');
    if (!raw) return null;
    const catalog = data.canonicalPlaceContexts;
    const nextRegions = data.materialLibrary?.regions;
    if (!names || rows !== catalog?.rows || admins !== catalog?.adminNodes || regions !== nextRegions || places !== data.materialLibrary?.places) {
      rows = catalog?.rows; admins = catalog?.adminNodes; regions = nextRegions; places = data.materialLibrary?.places;
      const entities = new Map();
      for (const table of [data.worldCalendarContext?.places, regions, data.boardFolderRegions, admins, places, rows]) {
        for (const row of Object.values(table || {})) if (row?.id) entities.set(row.id,row);
      }
      names = [...entities.values()].flatMap(row => completePlaceNames(row).map(name => [name.normalize('NFKC').toLowerCase(),row]));
    }
    const text = raw.normalize('NFKC').toLowerCase();
    let bestEnd = -1, bestLength = 0, matches = [];
    for (const [name,row] of names) {
      const start = text.lastIndexOf(name);
      if (start < 0 || name.length === 1 && text.trim() !== name) continue;
      const end = start + name.length;
      if (end < bestEnd || end === bestEnd && name.length < bestLength) continue;
      if (end !== bestEnd || name.length !== bestLength) matches = [];
      bestEnd = end; bestLength = name.length; matches.push(row);
    }
    if (matches.length < 2) return matches[0];
    const first = resolveWorldCalendar(data,matches[0]).realmId;
    return matches.every(row => resolveWorldCalendar(data,row).realmId === first) ? matches[0] : null;
  }
  scenePlaceReaders.set(data,placeIn);
  return placeIn;
}

export function createRealmSceneReader(data) {
  const placeIn=scenePlaceReader(data);
  function separateCards(entry) {
    if (!entry.text.includes('<time_loc>')) return [entry];
    const cards = [...entry.text.matchAll(/<time_loc>([\s\S]*?)<\/time_loc>/giu)];
    return cards.length < 2 ? [entry] : cards.reverse().map((match,index) => ({...entry,text:match[1],
      ...(index ? {ljPreSendScene:undefined} : {})}));
  }
  return function resolveRealmScene(entries, focus) {
    if (!hasWorldCalendar(data)) return {entries,realm:null};
    entries = entries.flatMap(separateCards);
    const base = resolveWorldCalendar(data);
    const read = entry => {
      const place = placeIn(entry);
      return (place && resolveWorldCalendar(data,place)) || entry.ljPreSendScene?.realm;
    };
    const known = entries.map(read);
    const hint = entries[0]?.ljPreSendScene?.realm;
    const focusRealm = hint && !placeIn(entries[0]) ? hint : focus ? resolveWorldCalendar(data,focus) : null;
    const latestRealm = focusRealm || known.find(Boolean);
    const freshDate = latestRealm && realmDateCandidates(timeText(entries[0] || {text:''}),latestRealm,false,true)
      .some(mark => mark.month && mark.day != null);
    const tail = entries[0]?.[olderRealmCards];
    function* olderCards() {
      for (const entry of tail()) yield* separateCards(entry);
    }
    const past = tail && olderCards();
    const prior = [];
    // The oldest undated location in the reading window may still belong to an earlier scene.
    if (past && entries.length && !known.at(-1) && (!freshDate || latestRealm?.timeStasis)) {
      for (let item = past.next(); !item.done; item = past.next()) {
        const card = item.value;
        prior.push(card);
        const realm = read(card);
        if (realm) { known[known.length-1] = realm; break; }
      }
    }
    let previous = base;
    for (let i = known.length-1; i>=0; i--) {
      previous = known[i] || previous;
      known[i] = previous;
    }
    const realm = focusRealm || known[0] || base;
    if (focus && known.length) known[0] = realm;
    const boundary = known.findIndex(other => other.realmId !== realm.realmId);
    const current = entries.slice(0,boundary < 0 ? entries.length : boundary)
      .map((entry,index) => ({...entry,floorRealm:known[index]}));
    if (realm.calendarBase === 'free' && !hasCalendarCycle(realm.calendarSpec)) return {entries:current,realm};
    // A stopped clock keeps the first attested time of this visit even after it leaves ordinary lookback.
    if (boundary < 0 && current.at(-1)?.floorRealm.timeStasis && past) {
      let pending = [];
      function appendFrozen(card) {
        pending.push(card);
        const owner = read(card);
        if (!owner) return true;
        if (!owner.timeStasis || owner.realmId !== realm.realmId) return false;
        for (const row of pending) {
          const time = structuredSceneFields(row.text).filter(f => f.kind === 'time').map(f => 'Time：'+f.value).join('\n');
          if (time) current.push({...row,text:time,locationBoundary:null,floorRealm:owner,realmClockAnchor:true});
        }
        pending = [];
        return true;
      }
      if (prior.every(appendFrozen)) for (let next = past.next(); !next.done; next = past.next()) {
        prior.push(next.value);
        if (!appendFrozen(next.value)) break;
      }
    }
    const hasDate = current.some(entry => realmDateCandidates(timeText(entry),realm,false,true).some(mark => mark.month && mark.day != null));
    if (!hasDate && current.length) {
      function dateAnchor(entry) {
        const marks = realmDateCandidates(timeText(entry),realm,false,true);
        const mark = marks.findLast(m => m.month && m.day != null);
        return mark && {...entry,text:'Time：'+mark.raw,realmDateAnchor:true,locationBoundary:null};
      }
      let anchor;
      if (boundary >= 0) {
        for (let i = boundary+1; i<entries.length && !anchor; ++i) {
          if (known[i].realmId === realm.realmId) anchor = dateAnchor(entries[i]);
        }
      }
      // Beyond the ordinary reading depth only an attested date is returned, never prose, weather or a clock.
      if (!anchor && past) {
        let pending = [];
        function inspect(card) {
          pending.push(card);
          const owner = read(card);
          if (!owner) return;
          if (owner.realmId === realm.realmId) anchor = pending.map(dateAnchor).find(Boolean);
          pending = [];
        }
        for (const card of prior) { inspect(card); if (anchor) break; }
        if (!anchor) for (let next = past.next(); !next.done; next = past.next()) {
          inspect(next.value);
          if (anchor) break;
        }
      }
      if (anchor) current.push(anchor);
    }
    return {entries:current,realm};
  };
}
