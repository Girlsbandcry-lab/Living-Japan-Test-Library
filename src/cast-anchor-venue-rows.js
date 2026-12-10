// LJ-4.3-ANCHOR-CONTENTS: read only the selected places and their real containment links.
export function isStreetCornerReserveEntity(entity) {
  if (entity?.reserveLane === 0 || entity?.reserveLane === 1) return entity.reserveLane === 1;
  return entity?.isReserve ?? String(entity?.ref?.path || '').includes('/reserve/');
}

export function isAdminDirectoryNode(node) {
  return Boolean(node && (node.isNavigation || node.browseOnly || node.isAdministrative || node.type === '行政区'
    || ['navigation-region','country','prefecture','county','city','ward','special_ward','town','village','administrative'].includes(node.kind)));
}

export async function readAnchorDirectoryChildren(catalog, parentId, {pageSize = 128, excludedIds, ...options} = {}) {
  const children = new Map();
  const seen = new Set();
  let offset = 0;
  for (;;) {
    const page = await catalog.browsePage(parentId,{...options, anchorFormalOnly:true, offset, limit:pageSize});
    for (const id of page?.excludedIds || []) excludedIds?.add(id);
    const items = page?.items || [];
    const previousSize = seen.size;
    for (const row of items) {
      if (!row?.id) continue;
      seen.add(row.id);
      if (catalog.isPlaceHidden?.(row.id) || isStreetCornerReserveEntity(row)) excludedIds?.add(row.id);
      else children.set(row.id,row);
    }
    const consumed = page?.nextOffset ?? offset + items.length;
    if (!(page?.hasMore ?? consumed < page?.total) || consumed<=offset
      || (page?.nextOffset===undefined && seen.size===previousSize)) break;
    offset = consumed;
  }
  return [...children.values()];
}

export async function collectAnchorVenueRows(catalog, subEntity, {directLeaves = null, includeSelf = false, subzoneIds} = {}) {
  if (!subEntity?.id || catalog.isPlaceHidden?.(subEntity.id) || isStreetCornerReserveEntity(subEntity)) return [];
  const rootId = subEntity.id;
  const excludedIds = new Set();
  const entities = new Map([[rootId,subEntity]]);
  const parentIds = new Map();
  const parentRanks = new Map();
  const queue = [subEntity];

  // Prefer a true interior over a second listing at street level. Malformed back-links cannot reparent an ancestor.
  function setParent(child, parent, rank) {
    if (child === rootId || child === parent || parentRanks.get(child)>=rank) return;
    for (let ancestor = parent; ancestor; ancestor = parentIds.get(ancestor)) if (ancestor === child) return;
    parentIds.set(child,parent);
    parentRanks.set(child,rank);
  }

  async function contents(parent) {
    const listed = parent.id === rootId && Array.isArray(directLeaves) ? [...directLeaves]
      : await readAnchorDirectoryChildren(catalog,parent.id,{excludedIds});
    const listedIds = new Set(listed.map(row=>row.id));
    const outgoing = (parent.related || []).filter(edge=>edge.kind==='contains').map(edge=>edge.id);
    const formal = parent.canonicalPlace && (parent.kind === 'facility' || parent.kind === 'station')
      ? await catalog.requestMemberIds?.(parent.id,parent) : null;
    const missing = [...new Set([...outgoing,...(formal || [])])].filter(id=>id && id!==rootId && !subzoneIds?.has(id) && !listedIds.has(id)
      && !excludedIds.has(id) && !catalog.isPlaceHidden?.(id));
    for (let i=0; i<missing.length; i+=32) {
      const extra = await Promise.all(missing.slice(i,i+32).map(async id=>{
        if (entities.has(id)) return entities.get(id);
        const status = await catalog.reserveStatus?.(id,{anchorFormalOnly:true});
        if (status && status!=='formal') {
          excludedIds.add(id);
          return null;
        }
        const row = catalog.get?.(id) || await catalog.resolve?.(id);
        return status==='formal' && isStreetCornerReserveEntity(row) ? {...row,isReserve:false,reserveLane:0} : row;
      }));
      listed.push(...extra.filter(Boolean));
    }
    return listed;
  }

  for (let i=0; i<queue.length;) {
    const batch = queue.slice(i,i+8);
    i += batch.length;
    const pages = await Promise.all(batch.map(contents));
    for (const [index,children] of pages.entries()) {
      for (const child of children) {
        if (!child?.id || child.id===rootId || child.livingAreaRole==='large' || subzoneIds?.has(child.id) || excludedIds.has(child.id) || isStreetCornerReserveEntity(child)
          || catalog.isPlaceHidden?.(child.id)) continue;
        const section = ['floor','facility_section','technical_shell','wrapper'].includes(child.kind) || child.technicalShell;
        if (isAdminDirectoryNode(child) && !section) continue;
        setParent(child.id,batch[index].id,batch[index].id===rootId ? -1 : 0);
        if (entities.has(child.id)) continue;
        entities.set(child.id,child);
        if (section || child.hasChildren || child.childCount>0 || ['station','facility'].includes(child.kind)
          || child.related?.some(edge=>edge.kind==='contains')) queue.push(child);
      }
    }
  }

  // Some lightweight directory rows list the building only on the tenant side.
  for (const child of entities.values()) {
    const offer = (id,rank) => { if (id!==rootId && entities.has(id)) setParent(child.id,id,rank); };
    offer(child.parentId,4);
    for (const edge of child.related || []) if (edge.kind==='within') offer(edge.id,edge.membershipKind==='facility_member' ? 3 : 2);
    for (const ref of child.parents || []) offer(ref.id || ref,1);
  }
  const rows = [];
  for (const entity of entities.values()) {
    if (entity.id===rootId && !includeSelf || entity.browseOnly || entity.technicalShell) continue;
    const parents = [];
    for (let id=parentIds.get(entity.id); id && id!==rootId; id=parentIds.get(id)) {
      const parent = entities.get(id);
      if (!parent.technicalShell && !['wrapper','technical_shell'].includes(parent.kind)) parents.push(parent);
    }
    rows.push({entity,parents:parents.reverse()});
  }
  return rows;
}
