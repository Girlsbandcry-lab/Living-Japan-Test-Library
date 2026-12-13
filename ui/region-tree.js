import {esc} from './dom.js';

// LJ-R71-TREE: browsing and membership use the same directory order, path and disclosure.
export function readRegionBranch(catalog,id,pathIds,{offset=0,limit=64,regionOrder='heat',regionFilter,favoriteIds,entityIds,administrativeOnly=false}={}) {
  return catalog.browsePage(id,{offset,limit,pathIds,regionOrder,regionFilter,favoriteIds,entityIds,
    ...(administrativeOnly && {administrativeOnly:true})});
}

export function treeDisclosure(entry,expandable,open,attributes) {
  if (!expandable) return '<span class="lj-arrow"></span>';
  const label=(open?'收起':'展开')+esc(entry.name || entry.label);
  return '<button type="button" class="lj-arrow" '+attributes+' aria-label="'+label+'" aria-expanded="'+open+'">'+(open?'⌄':'›')+'</button>';
}
