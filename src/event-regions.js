import {foldSmartKey} from './smart-name-folding.js';
import {registeredActivationNames} from './place-surface-names.js';

export function ancestors(nodes,id) {
  const path=[],seen=new Set();
  while(nodes.has(id) && !seen.has(id)) {
    seen.add(id);
    const node=nodes.get(id);
    path.unshift(node);
    id=node.parentId;
  }
  return path;
}

// LJ-R64-EVENT-TREE: the calendar and scene must resolve a written scope to the same single branch.
const trees=new WeakMap();
export function eventRegionTree(data,fallback) {
  const source=data.boardFolderRegions;
  if (!source && !fallback) return null;
  if (source && trees.has(source)) return trees.get(source);
  const folders=source ? new Map(Object.values(source).map(row=>[row.id,row])) : fallback;
  const byName=new Map(), paths=new Map();
  for (const row of folders.values()) {
    const record=data.canonicalPlaceContexts?.rows?.[row.id] || row;
    for (const label of [row.name || row.label,...registeredActivationNames(record)]) {
      if (!label) continue;
      const key=foldSmartKey(label);
      if (!byName.has(key)) byName.set(key,new Set());
      byName.get(key).add(row.id);
    }
    paths.set(row.id,ancestors(folders,row.id));
  }
  function resolve(parts,owner) {
    if (!parts.length) return paths.get(owner) || [];
    const ids=parts.map(part=>byName.get(foldSmartKey(typeof part==='string'?part:part.name || part.label)));
    if (ids.some(set=>!set)) return [];
    let found;
    for (const id of ids.at(-1)) {
      const line=paths.get(id);
      if (folders.has(owner) && !line.some(node=>node.id===owner)) continue;
      let next=0;
      for (const node of line) if (ids[next]?.has(node.id)) next++;
      if (next!==parts.length) continue;
      if (found) return [];
      found=line;
    }
    return found || [];
  }
  function branch(row) {
    const id=[row?.id,row?.climateRegionId,row?.adminNodeId,row?.adminPath?.at(-1)].find(key=>folders.has(key));
    return paths.get(id) || [];
  }
  const tree={folders,byName,resolve,branch};
  if (source) trees.set(source,tree);
  return tree;
}
