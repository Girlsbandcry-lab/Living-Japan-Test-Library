import {storyClockPeriod} from './story-time-nodes.js';

const ambiguousReasons = new Set([
  'administrative_context_missing', 'administrative_context_ambiguous',
  'administrative_context_mismatch', 'ambiguous_named_place',
]);

// LJ-BASE14-CALENDAR: the active stage and the recorded precision determine whether a date reminder applies.
export function guardDateState(diagnostics) {
  if (diagnostics?.calendarMode === 'stage') return 'stage';
  const state = diagnostics?.restoredStoryState ?? diagnostics?.channels?.TN?.state;
  if (Number.isInteger(state?.date?.month) && Number.isInteger(state.date.day)) return 'day';
  const clock = state?.clockEndpoint ?? state?.timeRange?.endPoint;
  if (Number.isInteger(clock?.hour) && Number.isInteger(clock.minute) && !storyClockPeriod(state)) return 'clock-without-day';
  return Number.isInteger(state?.date?.month) ? 'partial' : 'absent';
}

export const guardHasDate = diagnostics => ['day','partial','stage'].includes(guardDateState(diagnostics));

export function worldbookGuardKind(record, macroState, repaired = false) {
  if (macroState === 'slot-closed') return 'macro-slot-closed';
  if (macroState === 'bound-inactive') return 'macro-bound-inactive';
  if (macroState === 'absent') return 'macro-entry-absent';
  if (macroState === 'present' && repaired) return 'none';
  if (macroState === 'present' && record.status === 'macro_not_expanded') return 'macro-entry-skipped';
  return injectionGuardKind(record);
}

// LJ-R41-GUARD: classify the completed request's existing evidence, without a second scan.
export function injectionGuardKind(record) {
  if (record.status === 'macro_not_expanded') return 'missing-macro';
  if (record.status === 'macro_dropped') return 'dropped-macro';
  const d = record.diagnostics;
  const dateState = guardDateState(d);
  if (dateState === 'clock-without-day') return 'missing-month-day';
  const hasDate = dateState !== 'absent';
  const place = d.placeMatch;
  const direct = place?.directPlaceIds ?? d.livingAreaExpansion?.directPlaceIds;
  const hasPlace = !!(direct?.length || d.genericPlaceFallback || d.materialPipeline?.selected?.some(hit => hit.genericFallback));
  const reasons = [place?.stopReason, ...(place?.administrativeRejections || []).map(hit => hit.reason)];
  const ambiguous = !direct?.length && reasons.some(reason => ambiguousReasons.has(reason) &&
    (hasDate || reason !== 'administrative_context_missing'));
  if (!hasDate && !hasPlace && !ambiguous) return 'missing-both';
  if (!hasDate && hasPlace) return 'missing-time';
  if (ambiguous) return 'ambiguous-place';
  if (!hasPlace) return 'missing-place';
  return 'none';
}
