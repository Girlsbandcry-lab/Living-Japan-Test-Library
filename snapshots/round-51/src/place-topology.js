// LJ-R30-PLACE-TOPOLOGY: author content supplies editable fields; the catalog supplies spatial identity and ordered edges.
export function mergePlaceTopology(base, overlay) {
  const row = {...base, ...overlay};
  if (overlay.summary === undefined && base?.summary !== undefined) row.summary = base.summary;
  for (const key of ['kind', 'livingAreaRole', 'adminNodeId', 'adminPath', 'childCount']) {
    if (overlay.authoredParentOverride && (key === 'adminNodeId' || key === 'adminPath') && overlay[key] != null) continue;
    if (base?.[key] != null && (key !== 'kind' || base.kind !== 'content_object')) row[key] = base[key];
  }
  const edges = new Map();
  const baseEdges = (base?.related || []).filter(edge => !overlay.authoredParentOverride || edge.kind !== 'within');
  for (const edge of [...baseEdges, ...(overlay.related || []), ...(overlay.parentId ? [{id:overlay.parentId,kind:'within'}] : [])]) {
    if (!edge?.id) continue;
    const key = JSON.stringify([edge.kind, edge.id]);
    edges.set(key, edges.has(key) ? {...edge, ...edges.get(key)} : edge);
  }
  row.related = [...edges.values()];
  row.packageIds = [...new Set([...(base?.packageIds || []), ...(overlay.packageIds || [])])];
  return row;
}
