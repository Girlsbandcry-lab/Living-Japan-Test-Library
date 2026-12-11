// LJ-4.2-PLACE-PROSE: one active text per place, with the other installed editions available on demand.
export const officialProse = 'official', localProse = 'local';

export function workProseSource(work, row) {
  if (!row.authorBodyRef?.hasText && !row.body?.trim()) return null;
  const key = work.bundled ? officialProse : JSON.stringify([work.authorId, work.workId]);
  return {key, title:work.bundled ? '默认收录' : work.title || work.workId,
    ...(row.authorBodyRef ? {ref:row.authorBodyRef} : {body:row.body})};
}

export function selectPlaceProse(data, container) {
  for (const item of data.packages) {
    if (!item.proseSources) continue;
    const choice = container.placeProseChoices?.[item.placeId];
    const edition = item.proseSources.find(row => row.key === choice) || item.proseSources[0];
    item.proseSourceKey = edition.key;
    item.body = edition.body;
    item.authorBodyRef = edition.ref || (edition.builtinId && edition.body == null ? {hasText:true} : undefined);
    // Local edits win by default. An explicit choice of another installed edition keeps the edit in storage.
    item.usePublishedProse = choice === edition.key;
  }
}

export function proseEditions(item, localBody) {
  const sources = item?.proseSources || [];
  const local = typeof localBody === 'string' ? {key:localProse,title:'改稿',body:localBody} : null;
  const active = local && !item?.usePublishedProse ? local.key : item?.proseSourceKey || officialProse;
  const rows = local?.body.trim() ? [local,...sources] : sources;
  return {active, rows, stacked:rows.length > 1 && sources.some(row => row.key !== officialProse)};
}
