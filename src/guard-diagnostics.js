const ambiguousReasons = new Set([
  'administrative_context_missing', 'administrative_context_ambiguous',
  'administrative_context_mismatch', 'ambiguous_named_place',
]);

export const guardHasDate = diagnostics => Boolean((diagnostics?.restoredStoryState || diagnostics?.channels?.TN?.state)?.date);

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
  const hasDate = guardHasDate(d);
  const place = d.placeMatch;
  const direct = place?.directPlaceIds ?? d.livingAreaExpansion?.directPlaceIds;
  const hasPlace = !!(direct?.length || d.materialPipeline?.selected?.some(hit => hit.genericFallback));
  const reasons = [place?.stopReason, ...(place?.administrativeRejections || []).map(hit => hit.reason)];
  const ambiguous = !direct?.length && reasons.some(reason => ambiguousReasons.has(reason) &&
    (hasDate || reason !== 'administrative_context_missing'));
  if (!hasDate && !hasPlace && !ambiguous) return 'missing-both';
  if (!hasDate && hasPlace) return 'missing-time';
  if (ambiguous) return 'ambiguous-place';
  if (!hasPlace) return 'missing-place';
  return 'none';
}
