// LJ-R66-VENUE-GATES: keep a named stop and its category on the same entity.
export function venueAtEntity(hits, directIds) {
  const resolved=new Set();
  for(const id of directIds)for(const fragmentId of hits.byEntity?.get(id) || [])resolved.add(fragmentId);
  return (fragment,id)=>{
    if(fragment.venueTypeIds?.length || resolved.has(fragment.id))return Boolean(hits.byEntity?.get(id)?.has(fragment.id));
    // A text-only venue or an administrative scope can be known before a place exists.
    return hits.has(fragment.id);
  };
}
