// LJ-R74-DIRECTORY: a scope is inherited through the management tree, never through a generated region row.
function closestFolder(library, folderId, field) {
  const seen = new Set();
  for (let id = folderId; id && !seen.has(id);) {
    seen.add(id);
    const folder = library.categories[id];
    if (!folder) break;
    if (folder[field]!=null && folder[field]!=='') return folder;
    id = folder.parentId;
  }
}

export function folderScope(library, folderId) {
  const source=closestFolder(library,folderId,'authorRegionId');
  return {regionId:source?.authorRegionId || '@any',providerId:source?.id ?? null};
}

// LJ-PILOT-EVENT-LEAD · 空白继续向上找，0 是这层明确关闭。只把有效天数交给会期判断。
export function folderLead(library,folderId) {
  const source=closestFolder(library,folderId,'eventLeadDays');
  return {days:source?.eventLeadDays ?? 0,providerId:source?.id ?? null};
}

export function resolveEventLead(library,fragment) {
  if (!fragment.calendar?.start) return;
  const own=fragment.eventLeadDays!==undefined ? fragment.eventLeadDays : fragment.calendar.leadDays;
  const days=own ?? folderLead(library,subjectScopeParent(fragment)).days;
  fragment.eventLeadDays=own ?? null;
  fragment.calendar={...fragment.calendar,leadDays:days};
}

export function subjectScopeParent(fragment) {
  return Object.hasOwn(fragment, 'subjectParentId') ? fragment.subjectParentId : fragment.categoryId;
}

export function directoryBranch(library, id) {
  const children=new Map();
  for (const row of Object.values(library.categories)) {
    if (!children.has(row.parentId)) children.set(row.parentId,[]);
    children.get(row.parentId).push(row);
  }
  const categories=new Set([id]), follows=new Set([id]);
  for (const parent of categories) {
    for (const child of children.get(parent) || []) {
      categories.add(child.id);
      if (follows.has(parent) && !child.authorRegionId) follows.add(child.id);
    }
  }
  const all=new Set(), affected=new Set(), direct=new Set(), pieces=[], directPieces=[];
  for (const f of Object.values(library.fragments)) {
    const owner=subjectScopeParent(f);
    if (!categories.has(owner)) continue;
    const key=JSON.stringify([f.subjectId || f.categoryId,f.regionId]);
    all.add(key);
    if (follows.has(owner) && f.inheritRegion) affected.add(key);
    pieces.push(f);
    if (owner===id) {
      direct.add(key);
      directPieces.push(f);
    }
  }
  const directChildren=children.get(id) || [];
  return {categories,pieces,directPieces,directChildren,directCount:directChildren.length+direct.size,
    total:all.size,inherited:affected.size};
}
